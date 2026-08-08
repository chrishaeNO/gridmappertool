
'use client';

import {useState, useCallback, useRef, useEffect} from 'react';
import Header from '@/components/layout/header';
import GridMapper from '@/components/grid-mapper';
import FloatingInfoButton from '@/components/floating-info-button';
import {analyzeImageBrightness} from '@/ai/flows/analyze-image-brightness';
import type {ImageDimensions} from '@/components/image-workspace';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import { getColumnLabel } from '@/utils/columnLabels';
import { GridMapperProps } from '@/components/grid-mapper';
import { drawCompassLetters, getCompassLettersSpacing, hasCompassLetters, type CompassLettersSettings } from '@/utils/compass-letters-export';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import LoginModal from '@/components/auth/login-modal';
import ShareModal from '@/components/share-modal';
import ExportDialog from '@/components/export-dialog';
import MobileBottomNav from '@/components/layout/mobile-bottom-nav';
import MicrosoftIntegrationModal from '@/components/microsoft/microsoft-integration-modal';
import GoogleDriveIntegrationModal from '@/components/google/google-drive-integration-modal';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import ControlPanel from "@/components/control-panel";

function HomeContent() {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageDimensions, setImageDimensions] =
    useState<ImageDimensions | null>(null);
  const [cellSize, setCellSize] = useState<number>(5.5);
  const [unit, setUnit] = useState<'px' | 'mm'>('mm');
  const [dpi, setDpi] = useState<number>(96);
  const [gridOffset, setGridOffset] = useState<{x: number; y: number}>({
    x: 0,
    y: 0,
  });
  const [gridColor, setGridColor] = useState('#FFFFFF');
  const [labelColor, setLabelColor] = useState('#FFFFFF');
  const [backgroundColor, setBackgroundColor] = useState('#0f1729');
  const [gridThickness, setGridThickness] = useState<number>(1);
  const [splitCols, setSplitCols] = useState(1);
  const [splitRows, setSplitRows] = useState(1);
  const [sliceNames, setSliceNames] = useState<string[]>(['Slice 1']);
  const [showCenterCoords, setShowCenterCoords] = useState(false);
  const [showScaleBar, setShowScaleBar] = useState(true);
  const [isGridCropped, setIsGridCropped] = useState(false);
  const [selectedSliceIndex, setSelectedSliceIndex] = useState<number | null>(null);
  const [mapName, setMapName] = useState('My Grid Map');
  const [imageZoom, setImageZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [imageRotation, setImageRotation] = useState(0); // Rotation in degrees (0-359)
  const [isRotationMode, setIsRotationMode] = useState(false); // Interactive rotation mode
  const [sliceImageSettings, setSliceImageSettings] = useState<{
    [sliceIndex: number]: {
      zoom: number;
      panOffset: { x: number; y: number };
      rotation?: number;
    }
  }>({});
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
  const [currentMapId, setCurrentMapId] = useState<string | null>(null);
  const [isMapSaved, setIsMapSaved] = useState(false);
  const [isShared, setIsShared] = useState(false);
  const [accessCode, setAccessCode] = useState<string | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [showMicrosoftModal, setShowMicrosoftModal] = useState(false);
  const [showGoogleDriveModal, setShowGoogleDriveModal] = useState(false);
  const [activeTab, setActiveTab] = useState('onedrive');
  const [showReferencePoints, setShowReferencePoints] = useState(false);
  const [referenceColors, setReferenceColors] = useState({
    top: '#ffffff',    // White
    right: '#ff0000',  // Red
    bottom: '#000000', // Black
    left: '#01b050'    // Green (updated standard)
  });
  
  // Compass letters state (N, S, E, W)
  const [compassLetters, setCompassLetters] = useState({
    north: false,
    south: false,
    east: false,
    west: false
  });
  const { toast } = useToast();
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    // Set the workerSrc for pdfjs-dist. This is crucial for it to work in a webpack environment.
    // We use a local copy of the worker script served from the public directory.
    if (typeof window !== 'undefined') {
      pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
    }
  }, []);

  useEffect(() => {
    const totalSlices = splitCols * splitRows;
    setSliceNames(prev => {
      const newNames = [...prev];
      while (newNames.length < totalSlices) {
        newNames.push(`Slice ${newNames.length + 1}`);
      }
      return newNames.slice(0, totalSlices);
    });
  }, [splitCols, splitRows]);

  // Track current edit ID for header navigation
  const [currentEditId, setCurrentEditId] = useState<string | null>(null);

  // Load existing map for editing
  useEffect(() => {
    const editId = searchParams.get('edit');
    setCurrentEditId(editId);
    if (!editId || !user) return;

    const loadMapForEditing = async () => {
      try {
        const response = await fetch(`/api/grid-maps/${editId}`, {
          credentials: 'include',
        });

        if (!response.ok) {
          toast({
            variant: 'destructive',
            title: 'Map Not Found',
            description: 'The map you are trying to edit could not be found.',
          });
          return;
        }

        const mapData = await response.json();
        
        // Check if user owns this map
        if (mapData.userId !== user.id) {
          toast({
            variant: 'destructive',
            title: 'Access Denied',
            description: 'You can only edit maps that you created.',
          });
          return;
        }

        // Parse JSON fields from Prisma if they are strings
        const parsedImageDimensions = typeof mapData.imageDimensions === 'string' 
          ? JSON.parse(mapData.imageDimensions) 
          : mapData.imageDimensions;
        const parsedGridOffset = typeof mapData.gridOffset === 'string' 
          ? JSON.parse(mapData.gridOffset) 
          : mapData.gridOffset;
        const parsedPanOffset = typeof mapData.panOffset === 'string' 
          ? JSON.parse(mapData.panOffset) 
          : mapData.panOffset;
        const parsedSliceNames = typeof mapData.sliceNames === 'string' 
          ? JSON.parse(mapData.sliceNames) 
          : mapData.sliceNames;
        
        // Convert sliceNames object to array if needed
        const sliceNamesArray = Array.isArray(parsedSliceNames) 
          ? parsedSliceNames 
          : parsedSliceNames && typeof parsedSliceNames === 'object'
            ? Object.values(parsedSliceNames)
            : ['Slice 1'];
        const parsedReferenceColors = typeof mapData.referenceColors === 'string' 
          ? JSON.parse(mapData.referenceColors) 
          : mapData.referenceColors;
        const parsedSliceImageSettings = typeof mapData.sliceImageSettings === 'string' 
          ? JSON.parse(mapData.sliceImageSettings) 
          : mapData.sliceImageSettings;

        // Load map data into state
        setCurrentMapId(editId);
        setMapName(mapData.name || 'My Grid Map');
        setImageSrc(mapData.imageSrc || null);
        setImageDimensions(parsedImageDimensions || null);
        setCellSize(mapData.cellSize || 50);
        setUnit(mapData.unit || 'px');
        setDpi(mapData.dpi || 96);
        setGridOffset(parsedGridOffset || { x: 0, y: 0 });
        setGridColor(mapData.gridColor || '#000000');
        setLabelColor(mapData.labelColor || '#000000');
        setBackgroundColor(mapData.backgroundColor || '#ffffff');
        setGridThickness(mapData.gridThickness || 1);
        setSplitCols(mapData.splitCols || 1);
        setSplitRows(mapData.splitRows || 1);
        setSliceNames(sliceNamesArray);
        setShowCenterCoords(mapData.showCenterCoords || false);
        setShowScaleBar(mapData.showScaleBar ?? true);
        setImageZoom(mapData.imageZoom || 1);
        setImageRotation(mapData.imageRotation || 0);
        setPanOffset(parsedPanOffset || { x: 0, y: 0 });
        setIsShared(mapData.shared || false);
        setAccessCode(mapData.accessCode || null);
        setShowReferencePoints(mapData.showReferencePoints || false);
        setReferenceColors(parsedReferenceColors || {
          top: '#ffffff',
          right: '#ff0000',
          bottom: '#000000',
          left: '#01b050'
        });
        setSliceImageSettings(parsedSliceImageSettings || {});
        
        // Load compass letters settings
        setCompassLetters(mapData.compassLetters || {
          north: false,
          south: false,
          east: false,
          west: false
        });
        
        setIsMapSaved(true);

        toast({
          title: 'Map Loaded',
          description: 'Your map has been loaded for editing.',
        });
      } catch (error) {
        console.error('Error loading map for editing:', error);
        toast({
          variant: 'destructive',
          title: 'Load Failed',
          description: 'Failed to load the map for editing.',
        });
      }
    };

    loadMapForEditing();
  }, [searchParams, user, toast]);

    useEffect(() => {
    // Reset pan and zoom when a new image is uploaded
    if (imageSrc) {
      setImageZoom(1);
      setPanOffset({ x: 0, y: 0 });
    }
  }, [imageSrc]);

  type ImageContrastAnalysis = {
    brightness: 'light' | 'dark';
    confidence: number;
    meanLuminance: number;
    medianLuminance: number;
    blackContrast: number;
    whiteContrast: number;
  };

  const analyzeImageContrast = async (dataUrl: string): Promise<ImageContrastAnalysis> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not create image analysis canvas'));
          return;
        }

        const scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        ctx.drawImage(img, 0, 0);

        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const luminances: number[] = [];
        let blackContrast = 0;
        let whiteContrast = 0;

        for (let i = 0; i < pixels.length; i += 4) {
          const alpha = pixels[i + 3] / 255;
          if (alpha < 0.1) continue;

          const channels = [pixels[i], pixels[i + 1], pixels[i + 2]].map(channel => {
            const normalized = channel / 255;
            return normalized <= 0.03928
              ? normalized / 12.92
              : ((normalized + 0.055) / 1.055) ** 2.4;
          });
          const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
          luminances.push(luminance);
          blackContrast += (luminance + 0.05) / 0.05;
          whiteContrast += 1.05 / (luminance + 0.05);
        }

        if (luminances.length === 0) {
          reject(new Error('Image contains no visible pixels'));
          return;
        }

        luminances.sort((a, b) => a - b);
        const meanLuminance = luminances.reduce((sum, value) => sum + value, 0) / luminances.length;
        const medianLuminance = luminances[Math.floor(luminances.length / 2)];
        const averageBlackContrast = blackContrast / luminances.length;
        const averageWhiteContrast = whiteContrast / luminances.length;
        const contrastDifference = Math.abs(averageBlackContrast - averageWhiteContrast);
        const confidence = Math.min(1, contrastDifference / Math.max(averageBlackContrast, averageWhiteContrast));

        resolve({
          brightness: averageBlackContrast >= averageWhiteContrast ? 'light' : 'dark',
          confidence,
          meanLuminance,
          medianLuminance,
          blackContrast: averageBlackContrast,
          whiteContrast: averageWhiteContrast,
        });
      };
      img.onerror = () => reject(new Error('Could not load image for analysis'));
      img.src = dataUrl;
    });
  };

  const processImage = async (dataUrl: string) => {
      setImageSrc(dataUrl);
      
      // Load image to get dimensions - wait for it to complete
      const img = new Image();
      const dimensions = await new Promise<{width: number, height: number}>((resolve) => {
        img.onload = () => {
          resolve({
            width: img.naturalWidth,
            height: img.naturalHeight
          });
        };
        img.src = dataUrl;
      });
      
      setImageDimensions(dimensions);
      console.log('Image dimensions set:', dimensions);
      
      if (isMobileSheetOpen) {
        setIsMobileSheetOpen(false);
      }
      
      toast({
        title: 'Analyzing Image...',
        description: 'Automatically adjusting colors for best contrast.',
      });
      try {
        const localAnalysis = await analyzeImageContrast(dataUrl);
        const aiAnalysis = await analyzeImageBrightness({ photoDataUri: dataUrl });
        const useLightOverlay = localAnalysis.brightness === 'dark' ||
          (localAnalysis.confidence < 0.12 && aiAnalysis?.brightness === 'dark');
        const overlayColor = useLightOverlay ? '#FFFFFF' : '#000000';
        setGridColor(overlayColor);
        setLabelColor(overlayColor);
        toast({
          title: 'Color Contrast Set',
          description: `Grid and labels adjusted using image luminance and contrast analysis (${Math.round(localAnalysis.confidence * 100)}% confidence).`,
        });
      } catch (error) {
        console.error('Error analyzing image brightness:', error);
        try {
          const fallbackAnalysis = await analyzeImageContrast(dataUrl);
          const overlayColor = fallbackAnalysis.brightness === 'dark' ? '#FFFFFF' : '#000000';
          setGridColor(overlayColor);
          setLabelColor(overlayColor);
          toast({
            title: 'Color Contrast Set',
            description: 'Grid and labels adjusted using local image contrast analysis.',
          });
        } catch (fallbackError) {
          setGridColor('#000000');
          setLabelColor('#000000');
          toast({
            variant: 'destructive',
            title: 'Using Default Colors',
            description: 'Could not analyze image contrast.',
          });
        }
      }
  }

  // Functions for handling slice-specific image settings
  const getSliceImageSettings = (sliceIndex: number) => {
    return sliceImageSettings[sliceIndex] || {
      zoom: imageZoom,
      panOffset: { ...panOffset }
    };
  };

  const updateSliceImageSettings = (sliceIndex: number, settings: { zoom?: number; panOffset?: { x: number; y: number } }) => {
    setSliceImageSettings(prev => ({
      ...prev,
      [sliceIndex]: {
        zoom: settings.zoom ?? prev[sliceIndex]?.zoom ?? imageZoom,
        panOffset: settings.panOffset ?? prev[sliceIndex]?.panOffset ?? { ...panOffset }
      }
    }));
  };

  const resetSliceImageSettings = (sliceIndex: number) => {
    setSliceImageSettings(prev => {
      const newSettings = { ...prev };
      delete newSettings[sliceIndex];
      return newSettings;
    });
  };

  const resetAllSliceImageSettings = () => {
    setSliceImageSettings({});
  };

  const handleImageUpload = (file: File) => {
    setImageFile(file);
    const reader = new FileReader();

    if (file.type.startsWith('image/')) {
        reader.onload = async e => {
            const result = e.target?.result as string;
            await processImage(result);
        };
        reader.readAsDataURL(file);
    } else if (file.type === 'application/pdf') {
        reader.onload = async e => {
            const arrayBuffer = e.target?.result as ArrayBuffer;
            try {
                
                // Check if pdfjs is properly loaded
                if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
                    console.error('PDF.js worker not configured');
                    throw new Error('PDF.js worker not properly configured');
                }
                
                const loadingTask = pdfjsLib.getDocument({
                    data: arrayBuffer,
                });
                
                const pdf = await loadingTask.promise;
                
                const page = await pdf.getPage(1); // Get the first page
                
                const viewport = page.getViewport({ scale: 2.0 }); // Increase scale for better resolution
                const canvas = document.createElement('canvas');
                const context = canvas.getContext('2d');
                canvas.height = viewport.height;
                canvas.width = viewport.width;

                if (!context) {
                    throw new Error("Could not get canvas context");
                }

                await page.render({ canvasContext: context, viewport: viewport }).promise;
                
                const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
                await processImage(dataUrl);

            } catch (error) {
                console.error("Detailed PDF processing error:", error);
                toast({
                    variant: 'destructive',
                    title: 'PDF Processing Failed',
                    description: error instanceof Error ? error.message : 'Could not render the PDF file.',
                });
            }
        };
        reader.readAsArrayBuffer(file);
    } else {
        toast({
            variant: 'destructive',
            title: 'Unsupported File Type',
            description: 'Please upload an image or a PDF file.',
        });
    }
  };

  const saveMap = async (): Promise<boolean> => {
    if (!user) {
      setShowLoginModal(true);
      return false;
    }

    if (!imageSrc) {
      toast({
        variant: 'destructive',
        title: 'No Image',
        description: 'Please upload an image before saving.',
      });
      return false;
    }

    // Check map limit for new maps (not when updating existing ones)
    if (!isMapSaved && !currentMapId) {
      try {
        const response = await fetch('/api/grid-maps-simple');
        if (response.ok) {
          const data = await response.json();
          const mapCount = data.maps?.length || 0;
          if (mapCount >= 10) {
            toast({
              variant: 'destructive',
              title: 'Map Limit Reached',
              description: 'You can only create up to 10 maps. Please delete some maps to create new ones.',
            });
            return false;
          }
        }
      } catch (error) {
        console.error('Failed to check map limit:', error);
      }
    }

    if (!imageDimensions) {
      console.log('imageDimensions is null/undefined when trying to save');
      toast({
        variant: 'destructive',
        title: 'Image Loading',
        description: 'Please wait for the image to finish loading before saving.',
      });
      return false;
    }

    console.log('Saving map with imageDimensions:', imageDimensions);

    try {
      // Convert sliceNames array to object format expected by API
      const sliceNamesObject = sliceNames.reduce((acc, name, index) => {
        acc[index.toString()] = name;
        return acc;
      }, {} as Record<string, string>);

      // Calculate cellSizePx from cellSize and unit
      const cellSizePx = unit === 'px' ? cellSize : (cellSize / 25.4) * dpi;

      const mapData = {
        name: mapName,
        imageSrc, // Use imageSrc to match Prisma schema
        ...(imageFile && {
          imageFile: {
            name: imageFile.name,
            size: imageFile.size,
            type: imageFile.type,
          },
        }),
        imageDimensions, // Now guaranteed to be defined due to validation above
        splitCols,
        splitRows,
        gridOffset,
        panOffset,
        imageZoom,
        imageRotation,
        showReferencePoints,
        gridColor,
        labelColor, // Use labelColor as expected by Prisma
        referenceColors,
        sliceNames: sliceNamesObject, // Convert array to object
        sliceImageSettings: sliceImageSettings || {},
        shared: isShared,
        // Compass letters settings
        compassLetters,
        // Add missing fields that Prisma expects
        cellSize,
        unit,
        dpi,
        backgroundColor,
        gridThickness,
        showCenterCoords,
        showScaleBar,
      };

      console.log('MapData being sent to API:', {
        ...mapData,
        imageSrc: mapData.imageSrc ? `[${mapData.imageSrc.length} chars]` : 'null'
      });

      if (currentMapId) {
        // Update existing map
        const response = await fetch(`/api/grid-maps/${currentMapId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
          body: JSON.stringify(mapData),
        });

        if (!response.ok) {
          const errorData = await response.text();
          console.error('Update failed - Status:', response.status);
          console.error('Update failed - Response:', errorData);
          throw new Error(`Failed to update map: ${response.status} - ${errorData}`);
        }

        toast({
          title: 'Map Updated',
          description: 'Your map has been successfully updated.',
        });
      } else {
        // Create new map
        const response = await fetch('/api/grid-maps', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          credentials: 'include',
          body: JSON.stringify(mapData),
        });

        if (!response.ok) {
          const errorData = await response.text();
          console.error('Save failed - Status:', response.status);
          console.error('Save failed - Response:', errorData);
          throw new Error(`Failed to save map: ${response.status} - ${errorData}`);
        }

        const newMap = await response.json();
        setCurrentMapId(newMap.id);
        
        // Notify header to refresh map count
        window.dispatchEvent(new CustomEvent('mapCountChanged'));
        
        toast({
          title: 'Map Saved',
          description: 'Your map has been successfully saved.',
        });
      }
      
      setIsMapSaved(true);
      return true;
    } catch (error) {
      console.error('Error saving map:', error);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: 'Failed to save your map. Please try again.',
      });
      return false;
    }
  };

  const handleShare = () => {
    if (!user) {
      setShowLoginModal(true);
      return;
    }

    if (!isMapSaved) {
      // Save first, then share
      saveMap().then((saved) => {
        if (saved) setShowShareModal(true);
      });
    } else {
      setShowShareModal(true);
    }
  };

  const handleOneDriveIntegration = () => {
    if (!user) {
      setShowLoginModal(true);
      return;
    }

    if (!imageSrc) {
      toast({
        variant: 'destructive',
        title: 'No Image',
        description: 'Please upload an image before saving to OneDrive.',
      });
      return;
    }

    setActiveTab('onedrive');
    setShowMicrosoftModal(true);
  };

  const handleTeamsIntegration = () => {
    if (!user) {
      setShowLoginModal(true);
      return;
    }

    if (!imageSrc) {
      toast({
        variant: 'destructive',
        title: 'No Image',
        description: 'Please upload an image before sharing to Teams.',
      });
      return;
    }

    setActiveTab('teams');
    setShowMicrosoftModal(true);
  };

  const handleGoogleDriveIntegration = () => {
    if (!user) {
      setShowLoginModal(true);
      return;
    }

    if (!imageSrc) {
      toast({
        variant: 'destructive',
        title: 'No Image',
        description: 'Please upload an image before saving to Google Drive.',
      });
      return;
    }

    setShowGoogleDriveModal(true);
  };

  const handleNewMap = () => {
    // Clear URL parameters (remove edit parameter and map ID)
    router.push('/');
    
    // Reset all state to create a new map
    setImageFile(null);
    setImageSrc(null);
    setImageDimensions(null);
    setGridOffset({ x: 0, y: 0 });
    setCellSize(50);
    setUnit('px');
    setDpi(96);
    setGridColor('#000000');
    setLabelColor('#000000');
    setGridThickness(1);
    setSplitCols(1);
    setSplitRows(1);
    setSliceNames(['Slice 1']);
    setShowCenterCoords(false);
    setShowScaleBar(true);
    setIsGridCropped(false);
    setSelectedSliceIndex(null);
    setMapName('My Grid Map');
    setImageZoom(1);
    setPanOffset({ x: 0, y: 0 });
    setImageRotation(0);
    setIsRotationMode(false);
    setSliceImageSettings({});
    setIsMapSaved(false);
    setIsShared(false);
    setAccessCode(null);
    setShowReferencePoints(false);
    setReferenceColors({
      top: '#ffffff',
      right: '#ff0000',
      bottom: '#000000',
      left: '#01b050'
    });
    
    // Reset compass letters settings
    setCompassLetters({
      north: false,
      south: false,
      east: false,
      west: false
    });
    
    toast({
      title: 'New Map Created',
      description: 'Ready to upload a new image and create your grid map.',
    });
  };

  const rotateImage = (direction: 'left' | 'right') => {
    const increment = direction === 'right' ? 90 : -90;
    
    if (selectedSliceIndex !== null) {
      // Rotate specific slice
      setSliceImageSettings(prev => {
        const currentRotation = prev[selectedSliceIndex]?.rotation || 0;
        let newRotation = currentRotation + increment;
        
        // Keep rotation between 0-359 degrees
        if (newRotation >= 360) newRotation -= 360;
        if (newRotation < 0) newRotation += 360;
        
        return {
          ...prev,
          [selectedSliceIndex]: {
            ...prev[selectedSliceIndex],
            zoom: prev[selectedSliceIndex]?.zoom || 1,
            panOffset: prev[selectedSliceIndex]?.panOffset || { x: 0, y: 0 },
            rotation: newRotation
          }
        };
      });
    } else {
      // Rotate global image
      setImageRotation(prev => {
        let newRotation = prev + increment;
        
        // Keep rotation between 0-359 degrees
        if (newRotation >= 360) newRotation -= 360;
        if (newRotation < 0) newRotation += 360;
        
        return newRotation;
      });
    }
  };

  const setNorthUp = () => {
    if (selectedSliceIndex !== null) {
      // Reset specific slice rotation
      setSliceImageSettings(prev => ({
        ...prev,
        [selectedSliceIndex]: {
          ...prev[selectedSliceIndex],
          zoom: prev[selectedSliceIndex]?.zoom || 1,
          panOffset: prev[selectedSliceIndex]?.panOffset || { x: 0, y: 0 },
          rotation: 0
        }
      }));
    } else {
      // Reset global rotation
      setImageRotation(0);
    }
  };

  const toggleRotationMode = () => {
    setIsRotationMode(prev => !prev);
  };

  const handleInteractiveRotation = (angle: number) => {
    // Normalize angle to 0-359 degrees
    let normalizedAngle = angle % 360;
    if (normalizedAngle < 0) normalizedAngle += 360;
    
    if (selectedSliceIndex !== null) {
      // Rotate specific slice
      setSliceImageSettings(prev => ({
        ...prev,
        [selectedSliceIndex]: {
          ...prev[selectedSliceIndex],
          zoom: prev[selectedSliceIndex]?.zoom || 1,
          panOffset: prev[selectedSliceIndex]?.panOffset || { x: 0, y: 0 },
          rotation: normalizedAngle
        }
      }));
    } else {
      // Rotate global image
      setImageRotation(normalizedAngle);
    }
  };

  const handleToggleShare = async (shared: boolean, accessCode?: string | null) => {
    if (!currentMapId || !user) return;

    try {
      const response = await fetch(`/api/grid-maps/${currentMapId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          name: mapName,
          imageSrc,
          ...(imageFile && {
            imageFile: {
              name: imageFile.name,
              size: imageFile.size,
              type: imageFile.type,
            },
          }),
          imageDimensions,
          cellSize,
          unit,
          dpi,
          gridOffset,
          gridColor,
          labelColor,
          backgroundColor,
          gridThickness,
          splitCols,
          splitRows,
          sliceNames,
          showCenterCoords,
          showScaleBar,
          imageZoom,
          panOffset,
          shared,
          accessCode,
          showReferencePoints,
          referenceColors,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to update map sharing');
      }
      
      setIsShared(shared);
      setAccessCode(accessCode || null);
      
      toast({
        title: isShared ? 'Map Made Private' : 'Map Made Public',
        description: isShared 
          ? 'Your map is now private and can only be accessed by you.'
          : 'Your map is now public and can be accessed by anyone with the link.',
      });
    } catch (error) {
      console.error('Error updating map sharing:', error);
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: 'Failed to update map sharing settings.',
      });
    }
  };

  const handleExportClick = useCallback(() => {
    if (!imageSrc || !imageDimensions) return;
    setShowExportDialog(true);
  }, [imageSrc, imageDimensions]);

  const handleExport = useCallback(async (exportSelectedSlices: boolean[]) => {
    if (!imageSrc || !imageDimensions) return;
    
    const selectedCount = exportSelectedSlices.filter(selected => selected).length;
    const totalSlices = splitCols * splitRows;
    
    if (selectedCount === 0) {
      toast({
        variant: 'destructive',
        title: 'No Slices Selected',
        description: 'Please select at least one slice to export.',
      });
      return;
    }
    
    toast({
      title: 'Exporting Slices...',
      description: `Generating and compressing ${selectedCount} of ${totalSlices} slices.`,
    });

    const zip = new JSZip();
    const EXPORT_DPI = 300;
    const scale = EXPORT_DPI / dpi;
    const { width, height } = imageDimensions;

    const cellSizePx = unit === 'px' ? cellSize : (cellSize / 25.4) * dpi;
    
    const exportLabelSize = Math.min(25, cellSizePx * 0.4) * scale;


    const img = new Image();
    img.crossOrigin = 'anonymous';
    
    const imageLoadPromise = new Promise<HTMLImageElement>((resolve, reject) => {
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not load the image for export.'));
    });

    img.src = imageSrc;

    try {
      await imageLoadPromise;

      for (let row = 0; row < splitRows; row++) {
        for (let col = 0; col < splitCols; col++) {
          const sliceIndex = row * splitCols + col;
          
          // Skip if this slice is not selected for export
          if (!exportSelectedSlices[sliceIndex]) {
            continue;
          }
          
          const sliceName = sliceNames[sliceIndex] || `slice-${row}-${col}`;
          
          const sliceWidth = width / splitCols;
          const sliceHeight = height / splitRows;
          const scaledSliceWidth = sliceWidth * scale;
          const scaledSliceHeight = sliceHeight * scale;

          const tempCanvas = document.createElement('canvas');
          const tempCtx = tempCanvas.getContext('2d');
          if (!tempCtx) continue;
          
          // Calculate extra space needed for reference lines
          let extraWidth = 0;
          let extraHeight = 0;
          let linePadding = 0;
          
          // Add extra spacing for badge when no reference points
          let badgeSpacing = 0;
          
          if (showReferencePoints) {
            linePadding = 20 * scale; // Økt fra 15px til 20px for mer spacing
            const lineThickness = 8 * scale; // Nøyaktig 8px som på skjermen
            extraWidth = (linePadding * 1.5) + lineThickness; // Ekstra høyre margin for rød linje
            extraHeight = (linePadding * 1.5) + lineThickness; // Ekstra bunn margin for sort linje
          } else {
            // Add spacing at top for badge when no reference lines
            badgeSpacing = 16 * scale; // Space for badge above labels
          }
          
          // Calculate extra space needed for compass letters
          const compassLettersSpacing = getCompassLettersSpacing(compassLetters, scale, showReferencePoints);
          extraWidth += compassLettersSpacing.left + compassLettersSpacing.right;
          extraHeight += compassLettersSpacing.top + compassLettersSpacing.bottom;
          
          // Add grid line thickness to ensure boundary lines are fully visible
          const scaledGridThickness = gridThickness * scale;
          tempCanvas.width = scaledSliceWidth + (2 * exportLabelSize) + extraWidth + scaledGridThickness;
          tempCanvas.height = scaledSliceHeight + (2 * exportLabelSize) + extraHeight + badgeSpacing + scaledGridThickness;
          
          tempCtx.fillStyle = backgroundColor;
          tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
          
          // Get slice-specific settings or use global settings
          const sliceSettings = sliceImageSettings[sliceIndex];
          const effectiveZoom = sliceSettings?.zoom ?? imageZoom;
          const effectivePanOffset = sliceSettings?.panOffset ?? panOffset;
          const effectiveRotation = sliceSettings?.rotation ?? imageRotation;
          
          const sliceX = col * sliceWidth;
          const sliceY = row * sliceHeight;

          // Offset image position to account for reference line margins, badge spacing, AND compass letters centering
          const imageOffsetX = exportLabelSize + (showReferencePoints ? linePadding : 0) + compassLettersSpacing.left;
          const imageOffsetY = exportLabelSize + (showReferencePoints ? linePadding : badgeSpacing) + compassLettersSpacing.top;
          
          // For slice-specific settings, we need to draw the image differently
          if (sliceSettings && (sliceSettings.zoom !== imageZoom || 
              sliceSettings.panOffset?.x !== panOffset.x || 
              sliceSettings.panOffset?.y !== panOffset.y ||
              sliceSettings.rotation !== imageRotation)) {
            
            // Set up clipping for this slice area
            tempCtx.save();
            tempCtx.beginPath();
            tempCtx.rect(imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight);
            tempCtx.clip();
            
            // Calculate what part of the original image to show based on slice settings
            // This mimics the CSS background-position behavior
            const scaledImageWidth = width * effectiveZoom;
            const scaledImageHeight = height * effectiveZoom;
            
            // Calculate the position offset
            const backgroundPosX = -((sliceX * effectiveZoom) - effectivePanOffset.x);
            const backgroundPosY = -((sliceY * effectiveZoom) - effectivePanOffset.y);
            
            // Apply rotation if needed
            if (effectiveRotation !== 0) {
              const centerX = imageOffsetX + scaledSliceWidth / 2;
              const centerY = imageOffsetY + scaledSliceHeight / 2;
              tempCtx.translate(centerX, centerY);
              tempCtx.rotate((effectiveRotation * Math.PI) / 180);
              tempCtx.translate(-centerX, -centerY);
            }
            
            // Draw the full scaled image at the calculated position
            tempCtx.drawImage(
                img,
                0, 0, width, height,
                imageOffsetX + (backgroundPosX * scale), imageOffsetY + (backgroundPosY * scale),
                scaledImageWidth * scale, scaledImageHeight * scale
            );
            
            tempCtx.restore();
          } else {
            // Standard slice drawing without custom settings
            tempCtx.save();
            
            // Apply clipping to slice area before rotation
            tempCtx.beginPath();
            tempCtx.rect(imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight);
            tempCtx.clip();
            
            // Apply rotation if needed
            if (effectiveRotation !== 0) {
              const centerX = imageOffsetX + scaledSliceWidth / 2;
              const centerY = imageOffsetY + scaledSliceHeight / 2;
              tempCtx.translate(centerX, centerY);
              tempCtx.rotate((effectiveRotation * Math.PI) / 180);
              tempCtx.translate(-centerX, -centerY);
            }
            
            tempCtx.drawImage(
                img,
                sliceX, sliceY, sliceWidth, sliceHeight,
                imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight
            );
            
            tempCtx.restore();
          }
          
          const scaledGridOffsetX = gridOffset.x * scale;
          const scaledGridOffsetY = gridOffset.y * scale;
          const scaledCellSize = cellSizePx * scale;

          const gridStartXOnSlice = scaledGridOffsetX - (sliceX * scale);
          const gridStartYOnSlice = scaledGridOffsetY - (sliceY * scale);

          const firstColOffset = gridStartXOnSlice < 0 ? (Math.ceil(Math.abs(gridStartXOnSlice) / scaledCellSize) * scaledCellSize) + gridStartXOnSlice : gridStartXOnSlice % scaledCellSize;
          const firstRowOffset = gridStartYOnSlice < 0 ? (Math.ceil(Math.abs(gridStartYOnSlice) / scaledCellSize) * scaledCellSize) + gridStartYOnSlice : gridStartYOnSlice % scaledCellSize;

          // Beregn startindeks for koordinater basert på slice-posisjon og grid-offset
          // Dette sikrer at hver slice har unike, kontinuerlige koordinater (samme logikk som i image-grid-display)
          const totalColsFromStart = Math.floor((sliceX - gridOffset.x + (firstColOffset / scale)) / cellSizePx);
          const totalRowsFromStart = Math.floor((sliceY - gridOffset.y + (firstRowOffset / scale)) / cellSizePx);

          const startColIndex = Math.max(0, totalColsFromStart);
          const startRowIndex = Math.max(0, totalRowsFromStart);
          
          // Use same precise calculations as the display component
          const actualGridWidth = scaledSliceWidth;
          const actualGridHeight = scaledSliceHeight;
          
          // Use EXACT same logic as image-grid-display.tsx for consistency
          const baseCellCols = Math.floor((actualGridWidth - firstColOffset) / scaledCellSize);
          const baseCellRows = Math.floor((actualGridHeight - firstRowOffset) / scaledCellSize);
          
          // Match display component: finalNumCols = numCols + 1, finalNumRows = numRows + 1
          const numCellCols = baseCellCols + 1;
          const numCellRows = baseCellRows + 1;
          
          // For drawing grid lines, we need one more line than the base cells
          const numColsToDraw = baseCellCols + 1;
          const numRowsToDraw = baseCellRows + 1;
          
          tempCtx.save();
          tempCtx.beginPath();
          tempCtx.rect(imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight);
          tempCtx.clip();
          
          tempCtx.translate(imageOffsetX, imageOffsetY);

          tempCtx.strokeStyle = gridColor;
          tempCtx.lineWidth = gridThickness * scale;
          
          // Draw grid lines including boundary lines
          for (let i = 0; i <= numColsToDraw; i++) {
              const x = firstColOffset + i * scaledCellSize;
              if (x >= 0 && x <= actualGridWidth) {
                  tempCtx.beginPath();
                  tempCtx.moveTo(x, 0);
                  tempCtx.lineTo(x, actualGridHeight);
                  tempCtx.stroke();
              }
          }
          for (let i = 0; i <= numRowsToDraw; i++) {
              const y = firstRowOffset + i * scaledCellSize;
               if (y >= 0 && y <= actualGridHeight) {
                  tempCtx.beginPath();
                  tempCtx.moveTo(0, y);
                  tempCtx.lineTo(actualGridWidth, y);
                  tempCtx.stroke();
              }
          }
          
          // Add boundary lines at right and bottom edges
          // Right edge line
          tempCtx.beginPath();
          tempCtx.moveTo(actualGridWidth, 0);
          tempCtx.lineTo(actualGridWidth, actualGridHeight);
          tempCtx.stroke();
          
          // Bottom edge line
          tempCtx.beginPath();
          tempCtx.moveTo(0, actualGridHeight);
          tempCtx.lineTo(actualGridWidth, actualGridHeight);
          tempCtx.stroke();
          tempCtx.restore();

          if (exportLabelSize > 0) {
            tempCtx.fillStyle = labelColor;
            const labelFontSize = Math.min(12 * scale, scaledCellSize * 0.3);
            tempCtx.font = `${labelFontSize}px sans-serif`;
            tempCtx.textAlign = 'center';
            tempCtx.textBaseline = 'middle';

            // Column labels - Top
            for (let i = 0; i < numCellCols; i++) {
                const xOnSlice = firstColOffset + i * scaledCellSize;
                
                // Only show labels for cells that are fully within the grid area
                if (xOnSlice >= 0 && xOnSlice + scaledCellSize <= actualGridWidth) {
                    const char = getColumnLabel(startColIndex + i);
                    // Top labels - positioned relative to grid, not canvas edge
                    const labelY = imageOffsetY - exportLabelSize / 2;
                    tempCtx.fillText(char, imageOffsetX + xOnSlice + scaledCellSize / 2, labelY);
                }
            }
            
            // Column labels - Bottom
            for (let i = 0; i < numCellCols; i++) {
                const xOnSlice = firstColOffset + i * scaledCellSize;
                
                // Only show labels for cells that are fully within the grid area
                if (xOnSlice >= 0 && xOnSlice + scaledCellSize <= actualGridWidth) {
                    const char = getColumnLabel(startColIndex + i);
                    // Bottom labels - positioned relative to grid, not canvas edge
                    const labelY = imageOffsetY + scaledSliceHeight + exportLabelSize / 2;
                    tempCtx.fillText(char, imageOffsetX + xOnSlice + scaledCellSize / 2, labelY);
                }
            }
            
            // Row labels - Left
            for (let i = 0; i < numCellRows; i++) {
                const yOnSlice = firstRowOffset + i * scaledCellSize;
                
                // Only show labels for cells that are fully within the grid area
                if (yOnSlice >= 0 && yOnSlice + scaledCellSize <= actualGridHeight) {
                    const numLabel = startRowIndex + i + 1;
                    // Left labels - positioned relative to grid, not canvas edge
                    const labelX = imageOffsetX - exportLabelSize / 2;
                    tempCtx.fillText(numLabel.toString(), labelX, imageOffsetY + yOnSlice + scaledCellSize / 2);
                }
            }
            
            // Row labels - Right
            for (let i = 0; i < numCellRows; i++) {
                const yOnSlice = firstRowOffset + i * scaledCellSize;
                
                // Only show labels for cells that are fully within the grid area
                if (yOnSlice >= 0 && yOnSlice + scaledCellSize <= actualGridHeight) {
                    const numLabel = startRowIndex + i + 1;
                    // Right labels - positioned relative to grid, not canvas edge
                    const labelX = imageOffsetX + scaledSliceWidth + exportLabelSize / 2;
                    tempCtx.fillText(numLabel.toString(), labelX, imageOffsetY + yOnSlice + scaledCellSize / 2);
                }
            }
          }
          
          // Add reference lines if enabled - SAMME SOM ORIGINAL
          if (showReferencePoints) {
            const lineThickness = 4 * scale; // Halvparten av tykkelsen (fra 8px til 4px)
            const sliceContentWidth = scaledSliceWidth + (2 * exportLabelSize); // Updated for labels on both sides
            const sliceContentHeight = scaledSliceHeight + (2 * exportLabelSize); // Updated for labels on top and bottom
            
            // REFERANSELINJER RUNDT GRID-INNHOLDET (med mellomrom fra grid-etiketter)
            const referenceSpacing = 10 * scale; // Mellomrom mellom etiketter og referanselinjer
            const contentWithLabelsWidth = scaledSliceWidth + (2 * exportLabelSize);
            const contentWithLabelsHeight = scaledSliceHeight + (2 * exportLabelSize);
            
            // Calculate position of content area (grid + labels) + spacing
            const contentStartX = imageOffsetX - exportLabelSize - referenceSpacing;
            const contentStartY = imageOffsetY - exportLabelSize - referenceSpacing;
            const contentWidth = contentWithLabelsWidth + (2 * referenceSpacing);
            const contentHeight = contentWithLabelsHeight + (2 * referenceSpacing);
            
            // Top line: over grid-kartet (kun grid-bredde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.top;
            tempCtx.fillRect(imageOffsetX, imageOffsetY - exportLabelSize - referenceSpacing - lineThickness, scaledSliceWidth, lineThickness);
            
            // Right line: til høyre for grid-kartet (kun grid-høyde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.right;
            tempCtx.fillRect(imageOffsetX + scaledSliceWidth + exportLabelSize + referenceSpacing, imageOffsetY, lineThickness, scaledSliceHeight);
            
            // Bottom line: under grid-kartet (kun grid-bredde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.bottom;
            tempCtx.fillRect(imageOffsetX, imageOffsetY + scaledSliceHeight + exportLabelSize + referenceSpacing, scaledSliceWidth, lineThickness);
            
            // Left line: til venstre for grid-kartet (kun grid-høyde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.left;
            tempCtx.fillRect(imageOffsetX - exportLabelSize - referenceSpacing - lineThickness, imageOffsetY, lineThickness, scaledSliceHeight);
          }
          
          // Add slice name and grid info badge
          tempCtx.save();
          
          // Calculate grid size with clear description
          const cellSizeMm = unit === 'mm' ? cellSize : ((cellSize / dpi) * 25.4);
          let gridSizeInfo;
          
          if (cellSizeMm >= 1000) {
            // For large cells, show in meters with clear scale indication
            const meters = (cellSizeMm / 1000).toFixed(1);
            gridSizeInfo = `Målestokk: ${meters}m per rute`;
          } else if (cellSizeMm >= 100) {
            // For medium-large cells, show in cm
            const cm = (cellSizeMm / 10).toFixed(0);
            gridSizeInfo = `Målestokk: ${cm}cm per rute`;
          } else if (cellSizeMm >= 10) {
            // For medium cells, show in cm with decimal
            const cm = (cellSizeMm / 10).toFixed(1);
            gridSizeInfo = `Målestokk: ${cm}cm per rute`;
          } else {
            // For small cells, show in mm
            gridSizeInfo = `Målestokk: ${cellSizeMm.toFixed(1)}mm per rute`;
          }
          
          // Very small badge styling for edge placement
          const badgeFontSize = Math.max(8, Math.min(10, scaledSliceWidth * 0.004)) * scale;
          tempCtx.font = `${badgeFontSize}px sans-serif`;
          tempCtx.textAlign = 'center';
          tempCtx.textBaseline = 'middle';
          
          // Calculate position - single line format
          const badgePadding = 2 * scale;
          
          // Combine map name, slice name and grid info on one line with clear formatting
          const combinedText = splitCols * splitRows > 1 
            ? `${mapName} (${sliceName}) • ${gridSizeInfo}`
            : `${mapName} • ${gridSizeInfo}`;
          const textWidth = tempCtx.measureText(combinedText).width;
          const badgeWidth = textWidth + badgePadding * 2;
          const badgeHeight = badgeFontSize + badgePadding * 2;
          
          // Position badge in the outer edge area
          let badgeX, badgeY;
          
          if (showReferencePoints) {
            // Place badge in the very top edge, between canvas edge and white reference line
            // This is in the margin space above the reference line
            badgeX = (tempCanvas.width - badgeWidth) / 2; // Center horizontally
            badgeY = badgePadding; // Very top edge with minimal padding
          } else {
            // Without reference points, place badge above the labels (between labels and canvas edge)
            badgeX = (tempCanvas.width - badgeWidth) / 2; // Center horizontally
            badgeY = (badgeSpacing - badgeHeight) / 2; // Center in the top spacing area
          }
          
          // Draw clean badge background (white to match reference line)
          const cornerRadius = 2 * scale;
          tempCtx.fillStyle = '#FFFFFF';
          tempCtx.beginPath();
          tempCtx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, cornerRadius);
          tempCtx.fill();
          
          // Draw combined text (black on white)
          tempCtx.fillStyle = '#000000';
          tempCtx.fillText(combinedText, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);
          
          tempCtx.restore();
          
          // Draw compass letters if any are enabled
          if (hasCompassLetters(compassLetters)) {
            drawCompassLetters(compassLetters, {
              canvas: tempCanvas,
              ctx: tempCtx,
              scale: scale,
              imageOffsetX: imageOffsetX,
              imageOffsetY: imageOffsetY,
              imageWidth: scaledSliceWidth,
              imageHeight: scaledSliceHeight,
              showReferencePoints: showReferencePoints,
              labelColor: labelColor
            });
          }
          
          const blob = await new Promise<Blob | null>(resolve => tempCanvas.toBlob(resolve, 'image/jpeg', 0.9));
          if (blob) {
            zip.file(`${sliceName}.jpg`, blob);
          }
        }
      }

      const zipBlob = await zip.generateAsync({type:"blob"});
      const sanitizedMapName = mapName.replace(/[^a-zA-Z0-9\-_]/g, '_');
      saveAs(zipBlob, `${sanitizedMapName}_gridmapped.zip`);

      toast({
          title: 'Export Successful',
          description: `Your gridded slices have been downloaded as "${sanitizedMapName}_gridmapped.zip".`,
      });
    } catch(err) {
        console.error(err);
        toast({
            variant: 'destructive',
            title: 'Export Failed',
            description: err instanceof Error ? err.message : 'An unknown error occurred during export.',
        });
    }
  }, [
    imageSrc,
    imageDimensions,
    cellSize,
    unit,
    dpi,
    gridOffset,
    toast,
    gridColor,
    labelColor,
    backgroundColor,
    gridThickness,
    splitCols,
    splitRows,
    sliceNames,
    showReferencePoints,
    referenceColors,
    mapName,
    imageZoom,
    panOffset,
    imageRotation,
    sliceImageSettings,
    compassLetters
  ]);

  const gridMapperProps: Omit<GridMapperProps, 'imageSrc' | 'imageDimensions' | 'onImageUpload' | 'onImageLoad' | 'gridOffset'> = {
    cellSize, setCellSize, unit, setUnit, dpi, setDpi, gridColor, setGridColor, labelColor, setLabelColor, backgroundColor, setBackgroundColor, gridThickness, setGridThickness, splitCols, setSplitCols, splitRows, setSplitRows, sliceNames, setSliceNames, showCenterCoords, setShowCenterCoords, showScaleBar, setShowScaleBar, isGridCropped, onGridCropChange: setIsGridCropped, selectedSliceIndex, setSelectedSliceIndex, mapName, setMapName, imageZoom, setImageZoom, panOffset, setPanOffset, sliceImageSettings, onSliceImageSettingsChange: updateSliceImageSettings, onResetSliceSettings: resetSliceImageSettings, onResetAllSliceSettings: resetAllSliceImageSettings, showReferencePoints, onToggleReferencePoints: setShowReferencePoints, referenceColors, setReferenceColors, imageRotation, onRotateImage: rotateImage, onSetNorthUp: setNorthUp, isRotationMode, onToggleRotationMode: toggleRotationMode, onInteractiveRotation: handleInteractiveRotation, compassLetters, onCompassLettersChange: setCompassLetters
  };

  return (
    <div className="flex flex-col h-dvh bg-background text-foreground">
      <Header
        onExport={handleExportClick}
        onShare={handleShare}
        onSave={saveMap}
        onNewMap={handleNewMap}
        onOneDriveIntegration={handleOneDriveIntegration}
        onTeamsIntegration={handleTeamsIntegration}
        onGoogleDriveIntegration={handleGoogleDriveIntegration}
        hasImage={!!imageSrc}
        onImageUpload={handleImageUpload}
        gridMapperProps={gridMapperProps}
        isMobileSheetOpen={isMobileSheetOpen}
        setMobileSheetOpen={setIsMobileSheetOpen}
        onMobileControlsToggle={() => setIsMobileSheetOpen(true)}
        showReferencePoints={showReferencePoints}
        onToggleReferencePoints={setShowReferencePoints}
        imageZoom={imageZoom}
        onZoomChange={setImageZoom}
        onFitToScreen={() => {
          setImageZoom(1);
          setPanOffset({ x: 0, y: 0 });
        }}
        referenceColors={referenceColors}
        onReferenceColorsChange={setReferenceColors}
        currentEditId={currentEditId}
      />
      <main className="flex-1 overflow-hidden mobile-bottom-spacing md:pb-0">
        <GridMapper
          imageSrc={imageSrc}
          imageFile={imageFile}
          imageDimensions={imageDimensions}
          onImageUpload={handleImageUpload}
          onImageLoad={setImageDimensions}
          gridOffset={gridOffset}
          showReferencePoints={showReferencePoints}
          referenceColors={referenceColors}
          setReferenceColors={setReferenceColors}
          imageRotation={imageRotation}
          onRotateImage={rotateImage}
          onSetNorthUp={setNorthUp}
          isRotationMode={isRotationMode}
          onToggleRotationMode={toggleRotationMode}
          onInteractiveRotation={handleInteractiveRotation}
          {...gridMapperProps}
        />
      </main>
      
      {/* Mobile Bottom Navigation */}
      <MobileBottomNav
        onControlsToggle={() => setIsMobileSheetOpen(true)}
        onSave={saveMap}
        onShare={handleShare}
        onNewMap={handleNewMap}
        hasImage={!!imageSrc}
        isEditorPage={true}
      />
      
      {/* Mobile Controls Sheet */}
      <Sheet open={isMobileSheetOpen} onOpenChange={setIsMobileSheetOpen}>
        <SheetContent side="left" className="p-0 w-full max-w-sm flex flex-col h-full">
          <SheetHeader className="p-4 border-b">
            <SheetTitle>Controls</SheetTitle>
            <SheetDescription>
              Adjust your image and grid settings here.
            </SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-hidden">
            <ControlPanel
            onImageUpload={handleImageUpload}
            imageSrc={imageSrc}
            imageFile={imageFile}
            imageDimensions={imageDimensions}
            hasImage={!!imageSrc}
            showReferencePoints={showReferencePoints}
            onToggleReferencePoints={setShowReferencePoints}
            referenceColors={referenceColors}
            setReferenceColors={setReferenceColors}
            imageRotation={imageRotation}
            onRotateImage={rotateImage}
            onSetNorthUp={setNorthUp}
            isRotationMode={isRotationMode}
            onToggleRotationMode={toggleRotationMode}
            {...gridMapperProps}
            setSliceNames={(index: number, newName: string) => {
              const newSliceNames = [...sliceNames];
              newSliceNames[index] = newName;
              setSliceNames(newSliceNames);
            }}
          />
          </div>
        </SheetContent>
      </Sheet>
      
      {/* Login Modal */}
      <LoginModal
        open={showLoginModal}
        onOpenChange={setShowLoginModal}
        onSuccess={() => {
          setShowLoginModal(false);
          // After login, try to save the map again
          if (!isMapSaved) {
            saveMap();
          }
        }}
        title="Sign In to Save Your Map"
        description="Please sign in to save and share your maps. Your work will be preserved."
      />
      
      {/* Export Dialog */}
      <ExportDialog
        open={showExportDialog}
        onOpenChange={setShowExportDialog}
        sliceNames={sliceNames}
        splitCols={splitCols}
        splitRows={splitRows}
        onExport={handleExport}
      />
      
      {/* Share Modal */}
      {currentMapId && (
        <ShareModal
          open={showShareModal}
          onOpenChange={setShowShareModal}
          mapId={currentMapId}
          mapName={mapName}
          isShared={isShared}
          accessCode={accessCode}
          onToggleShare={handleToggleShare}
        />
      )}

      {/* Microsoft Integration Modal */}
      <MicrosoftIntegrationModal
        open={showMicrosoftModal}
        onOpenChange={setShowMicrosoftModal}
        mapName={mapName}
        mapImageBlob={undefined} // Will be generated when needed
        mapUrl={currentMapId ? `/map/${currentMapId}` : undefined}
        initialTab={activeTab as 'onedrive' | 'teams'}
        onSaveComplete={(result) => {
          if (result.oneDriveUrl) {
            toast({
              title: 'Saved to OneDrive',
              description: 'Your grid map has been saved successfully.',
            });
          }
          if (result.teamsShared) {
            toast({
              title: 'Shared to Teams',
              description: 'Your grid map is ready to share with your team.',
            });
          }
        }}
      />

      {/* Google Drive Integration Modal */}
      <GoogleDriveIntegrationModal
        open={showGoogleDriveModal}
        onOpenChange={setShowGoogleDriveModal}
        mapName={mapName}
        mapImageBlob={undefined} // Will be generated when needed
        splitCols={splitCols}
        splitRows={splitRows}
        sliceNames={sliceNames}
        onGenerateImage={async () => {
          // Generate image using EXACT same logic as export function
          if (!imageSrc || !imageDimensions) {
            throw new Error('No image available to export');
          }

          const scale = 2; // High quality export
          const width = imageDimensions.width;
          const height = imageDimensions.height;
          const sliceWidth = width; // Single slice = full image
          const sliceHeight = height;
          const scaledSliceWidth = sliceWidth * scale;
          const scaledSliceHeight = sliceHeight * scale;

          const tempCanvas = document.createElement('canvas');
          const tempCtx = tempCanvas.getContext('2d');
          if (!tempCtx) throw new Error('Could not get canvas context');
          
          // EXACT same spacing calculations as export
          let extraWidth = 0;
          let extraHeight = 0;
          let linePadding = 0;
          let badgeSpacing = 0;
          
          if (showReferencePoints) {
            linePadding = 20 * scale;
            const lineThickness = 8 * scale;
            extraWidth = (linePadding * 1.5) + lineThickness;
            extraHeight = (linePadding * 1.5) + lineThickness;
          } else {
            badgeSpacing = 16 * scale;
          }
          
          const exportLabelSize = 40 * scale;
          const scaledGridThickness = gridThickness * scale;
          tempCanvas.width = scaledSliceWidth + (2 * exportLabelSize) + extraWidth + scaledGridThickness;
          tempCanvas.height = scaledSliceHeight + (2 * exportLabelSize) + extraHeight + badgeSpacing + scaledGridThickness;
          
          tempCtx.fillStyle = backgroundColor;
          tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
          
          // Load and draw image
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = imageSrc;
          });
          
          // EXACT same image positioning as export
          const imageOffsetX = exportLabelSize + (showReferencePoints ? linePadding : 0);
          const imageOffsetY = exportLabelSize + (showReferencePoints ? linePadding : badgeSpacing);
          
          tempCtx.drawImage(img, 0, 0, width, height, imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight);
          
          // EXACT same grid drawing as export
          const scaledGridOffsetX = gridOffset.x * scale;
          const scaledGridOffsetY = gridOffset.y * scale;
          const cellSizePx = unit === 'mm' ? (cellSize * dpi) / 25.4 : cellSize;
          const scaledCellSize = cellSizePx * scale;

          const gridStartXOnSlice = scaledGridOffsetX;
          const gridStartYOnSlice = scaledGridOffsetY;

          const firstColOffset = gridStartXOnSlice < 0 ? (Math.ceil(Math.abs(gridStartXOnSlice) / scaledCellSize) * scaledCellSize) + gridStartXOnSlice : gridStartXOnSlice % scaledCellSize;
          const firstRowOffset = gridStartYOnSlice < 0 ? (Math.ceil(Math.abs(gridStartYOnSlice) / scaledCellSize) * scaledCellSize) + gridStartYOnSlice : gridStartYOnSlice % scaledCellSize;

          const actualGridWidth = scaledSliceWidth;
          const actualGridHeight = scaledSliceHeight;
          
          const baseCellCols = Math.floor((actualGridWidth - firstColOffset) / scaledCellSize);
          const baseCellRows = Math.floor((actualGridHeight - firstRowOffset) / scaledCellSize);
          
          // Include partial cells at the edges to match display
          const numCellCols = Math.ceil(actualGridWidth / scaledCellSize);
          const numCellRows = Math.ceil(actualGridHeight / scaledCellSize);
          const numColsToDraw = baseCellCols + 1;
          const numRowsToDraw = baseCellRows + 1;
          
          // Draw grid with clipping
          tempCtx.save();
          tempCtx.beginPath();
          tempCtx.rect(imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight);
          tempCtx.clip();
          tempCtx.translate(imageOffsetX, imageOffsetY);

          tempCtx.strokeStyle = gridColor;
          tempCtx.lineWidth = gridThickness * scale;
          
          // Draw grid lines
          for (let i = 0; i <= numColsToDraw; i++) {
            const x = firstColOffset + i * scaledCellSize;
            if (x >= 0 && x <= actualGridWidth) {
              tempCtx.beginPath();
              tempCtx.moveTo(x, 0);
              tempCtx.lineTo(x, actualGridHeight);
              tempCtx.stroke();
            }
          }
          for (let i = 0; i <= numRowsToDraw; i++) {
            const y = firstRowOffset + i * scaledCellSize;
            if (y >= 0 && y <= actualGridHeight) {
              tempCtx.beginPath();
              tempCtx.moveTo(0, y);
              tempCtx.lineTo(actualGridWidth, y);
              tempCtx.stroke();
            }
          }
          
          // Boundary lines
          tempCtx.beginPath();
          tempCtx.moveTo(actualGridWidth, 0);
          tempCtx.lineTo(actualGridWidth, actualGridHeight);
          tempCtx.stroke();
          
          tempCtx.beginPath();
          tempCtx.moveTo(0, actualGridHeight);
          tempCtx.lineTo(actualGridWidth, actualGridHeight);
          tempCtx.stroke();
          tempCtx.restore();

          // EXACT same labels as export
          if (exportLabelSize > 0) {
            tempCtx.fillStyle = labelColor;
            const labelFontSize = Math.min(12 * scale, scaledCellSize * 0.3);
            tempCtx.font = `${labelFontSize}px sans-serif`;
            tempCtx.textAlign = 'center';
            tempCtx.textBaseline = 'middle';

            const startColIndex = 0;
            const startRowIndex = 0;

            // Column labels - Top
            for (let i = 0; i < numCellCols; i++) {
              const xOnSlice = firstColOffset + i * scaledCellSize;
              if (xOnSlice >= 0 && xOnSlice + scaledCellSize <= actualGridWidth) {
                const char = String.fromCharCode(65 + (startColIndex + i) % 26);
                tempCtx.fillText(char, imageOffsetX + xOnSlice + scaledCellSize / 2, (showReferencePoints ? linePadding : badgeSpacing) + exportLabelSize / 2);
              }
            }
            
            // Column labels - Bottom
            for (let i = 0; i < numCellCols; i++) {
              const xOnSlice = firstColOffset + i * scaledCellSize;
              if (xOnSlice >= 0 && xOnSlice + scaledCellSize <= actualGridWidth) {
                const char = String.fromCharCode(65 + (startColIndex + i) % 26);
                tempCtx.fillText(char, imageOffsetX + xOnSlice + scaledCellSize / 2, imageOffsetY + scaledSliceHeight + exportLabelSize / 2);
              }
            }
            
            // Row labels - Left
            for (let i = 0; i < numCellRows; i++) {
              const yOnSlice = firstRowOffset + i * scaledCellSize;
              if (yOnSlice >= 0 && yOnSlice + scaledCellSize <= actualGridHeight) {
                const numLabel = startRowIndex + i + 1;
                tempCtx.fillText(numLabel.toString(), (showReferencePoints ? linePadding : 0) + exportLabelSize / 2, imageOffsetY + yOnSlice + scaledCellSize / 2);
              }
            }
            
            // Row labels - Right
            for (let i = 0; i < numCellRows; i++) {
              const yOnSlice = firstRowOffset + i * scaledCellSize;
              if (yOnSlice >= 0 && yOnSlice + scaledCellSize <= actualGridHeight) {
                const numLabel = startRowIndex + i + 1;
                tempCtx.fillText(numLabel.toString(), imageOffsetX + scaledSliceWidth + exportLabelSize / 2, imageOffsetY + yOnSlice + scaledCellSize / 2);
              }
            }
          }
          
          // EXACT same reference lines as export
          if (showReferencePoints) {
            const lineThickness = 4 * scale;
            const totalCanvasWidth = tempCanvas.width;
            const totalCanvasHeight = tempCanvas.height;
            
            tempCtx.fillStyle = referenceColors.top;
            const topLineX = (totalCanvasWidth - scaledSliceWidth) / 2;
            tempCtx.fillRect(topLineX, 0, scaledSliceWidth, lineThickness);
            
            tempCtx.fillStyle = referenceColors.right;
            const rightLineY = (totalCanvasHeight - scaledSliceHeight) / 2;
            tempCtx.fillRect(totalCanvasWidth - lineThickness, rightLineY, lineThickness, scaledSliceHeight);
            
            tempCtx.fillStyle = referenceColors.bottom;
            const bottomLineX = (totalCanvasWidth - scaledSliceWidth) / 2;
            tempCtx.fillRect(bottomLineX, totalCanvasHeight - lineThickness, scaledSliceWidth, lineThickness);
            
            tempCtx.fillStyle = referenceColors.left;
            const leftLineY = (totalCanvasHeight - scaledSliceHeight) / 2;
            tempCtx.fillRect(0, leftLineY, lineThickness, scaledSliceHeight);
          }
          
          // EXACT same badge as export
          tempCtx.save();
          
          const cellSizeMm = unit === 'mm' ? cellSize : ((cellSize / dpi) * 25.4);
          let gridSizeInfo;
          
          if (cellSizeMm >= 1000) {
            const meters = (cellSizeMm / 1000).toFixed(1);
            gridSizeInfo = `Målestokk: ${meters}m per rute`;
          } else if (cellSizeMm >= 100) {
            const cm = (cellSizeMm / 10).toFixed(0);
            gridSizeInfo = `Målestokk: ${cm}cm per rute`;
          } else if (cellSizeMm >= 10) {
            const cm = (cellSizeMm / 10).toFixed(1);
            gridSizeInfo = `Målestokk: ${cm}cm per rute`;
          } else {
            gridSizeInfo = `Målestokk: ${cellSizeMm.toFixed(1)}mm per rute`;
          }
          
          const badgeFontSize = Math.max(8, Math.min(10, scaledSliceWidth * 0.004)) * scale;
          tempCtx.font = `${badgeFontSize}px sans-serif`;
          tempCtx.textAlign = 'center';
          tempCtx.textBaseline = 'middle';
          
          const badgePadding = 2 * scale;
          const combinedText = `${mapName} • ${gridSizeInfo}`;
          const textWidth = tempCtx.measureText(combinedText).width;
          const badgeWidth = textWidth + badgePadding * 2;
          const badgeHeight = badgeFontSize + badgePadding * 2;
          
          let badgeX, badgeY;
          if (showReferencePoints) {
            badgeX = (tempCanvas.width - badgeWidth) / 2;
            badgeY = badgePadding;
          } else {
            badgeX = (tempCanvas.width - badgeWidth) / 2;
            badgeY = (badgeSpacing - badgeHeight) / 2;
          }
          
          // White badge background with rounded corners
          const cornerRadius = 2 * scale;
          tempCtx.fillStyle = '#FFFFFF';
          tempCtx.beginPath();
          tempCtx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, cornerRadius);
          tempCtx.fill();
          
          // Black text on white background
          tempCtx.fillStyle = '#000000';
          tempCtx.fillText(combinedText, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);
          
          tempCtx.restore();
          
          return new Promise<Blob>((resolve, reject) => {
            tempCanvas.toBlob((blob) => {
              if (blob) resolve(blob);
              else reject(new Error('Failed to generate image'));
            }, 'image/png', 0.9);
          });
        }}
        onGenerateSliceImage={async (sliceIndex: number, sliceName: string) => {
          // Use EXACT same logic as handleExport for map splitting
          if (!imageSrc || !imageDimensions) {
            throw new Error('No image available to export');
          }

          const EXPORT_DPI = 300;
          const scale = EXPORT_DPI / dpi;
          const { width, height } = imageDimensions;

          const cellSizePx = unit === 'px' ? cellSize : (cellSize / 25.4) * dpi;
          const exportLabelSize = Math.min(25, cellSizePx * 0.4) * scale;

          const row = Math.floor(sliceIndex / splitCols);
          const col = sliceIndex % splitCols;
          
          const sliceWidth = width / splitCols;
          const sliceHeight = height / splitRows;
          const scaledSliceWidth = sliceWidth * scale;
          const scaledSliceHeight = sliceHeight * scale;

          const tempCanvas = document.createElement('canvas');
          const tempCtx = tempCanvas.getContext('2d');
          if (!tempCtx) throw new Error('Could not get canvas context');
          
          // Calculate extra space needed for reference lines - EXACT same as handleExport
          let extraWidth = 0;
          let extraHeight = 0;
          let linePadding = 0;
          let badgeSpacing = 0;
          
          if (showReferencePoints) {
            linePadding = 20 * scale;
            const lineThickness = 8 * scale;
            extraWidth = (linePadding * 1.5) + lineThickness;
            extraHeight = (linePadding * 1.5) + lineThickness;
          } else {
            badgeSpacing = 16 * scale;
          }
          
          // Calculate extra space needed for compass letters
          const compassLettersSpacing = getCompassLettersSpacing(compassLetters, scale, showReferencePoints);
          extraWidth += compassLettersSpacing.left + compassLettersSpacing.right;
          extraHeight += compassLettersSpacing.top + compassLettersSpacing.bottom;
          
          const scaledGridThickness = gridThickness * scale;
          tempCanvas.width = scaledSliceWidth + (2 * exportLabelSize) + extraWidth + scaledGridThickness;
          tempCanvas.height = scaledSliceHeight + (2 * exportLabelSize) + extraHeight + badgeSpacing + scaledGridThickness;
          
          tempCtx.fillStyle = backgroundColor;
          tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
          
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = reject;
            img.src = imageSrc;
          });
          
          const sliceX = col * sliceWidth;
          const sliceY = row * sliceHeight;

          // Offset image position - EXACT same as handleExport (including compass letters for centering)
          const imageOffsetX = exportLabelSize + (showReferencePoints ? linePadding : 0) + compassLettersSpacing.left;
          const imageOffsetY = exportLabelSize + (showReferencePoints ? linePadding : badgeSpacing) + compassLettersSpacing.top;
          
          // Standard slice drawing - EXACT same as handleExport
          tempCtx.save();
          tempCtx.beginPath();
          tempCtx.rect(imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight);
          tempCtx.clip();
          
          tempCtx.drawImage(
            img,
            sliceX, sliceY, sliceWidth, sliceHeight,
            imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight
          );
          
          tempCtx.restore();
          
          const scaledGridOffsetX = gridOffset.x * scale;
          const scaledGridOffsetY = gridOffset.y * scale;
          const scaledCellSize = cellSizePx * scale;

          const gridStartXOnSlice = scaledGridOffsetX - (sliceX * scale);
          const gridStartYOnSlice = scaledGridOffsetY - (sliceY * scale);

          const firstColOffset = gridStartXOnSlice < 0 ? (Math.ceil(Math.abs(gridStartXOnSlice) / scaledCellSize) * scaledCellSize) + gridStartXOnSlice : gridStartXOnSlice % scaledCellSize;
          const firstRowOffset = gridStartYOnSlice < 0 ? (Math.ceil(Math.abs(gridStartYOnSlice) / scaledCellSize) * scaledCellSize) + gridStartYOnSlice : gridStartYOnSlice % scaledCellSize;

          // Calculate start indices - EXACT same as handleExport
          const totalColsFromStart = Math.floor((sliceX - gridOffset.x + (firstColOffset / scale)) / cellSizePx);
          const totalRowsFromStart = Math.floor((sliceY - gridOffset.y + (firstRowOffset / scale)) / cellSizePx);

          const startColIndex = Math.max(0, totalColsFromStart);
          const startRowIndex = Math.max(0, totalRowsFromStart);
          
          const actualGridWidth = scaledSliceWidth;
          const actualGridHeight = scaledSliceHeight;
          
          // EXACT same logic as handleExport
          const baseCellCols = Math.floor((actualGridWidth - firstColOffset) / scaledCellSize);
          const baseCellRows = Math.floor((actualGridHeight - firstRowOffset) / scaledCellSize);
          
          const numCellCols = baseCellCols + 1;
          const numCellRows = baseCellRows + 1;
          
          const numColsToDraw = baseCellCols + 1;
          const numRowsToDraw = baseCellRows + 1;
          
          tempCtx.save();
          tempCtx.beginPath();
          tempCtx.rect(imageOffsetX, imageOffsetY, scaledSliceWidth, scaledSliceHeight);
          tempCtx.clip();
          
          tempCtx.translate(imageOffsetX, imageOffsetY);

          tempCtx.strokeStyle = gridColor;
          tempCtx.lineWidth = gridThickness * scale;
          
          // Draw grid lines - EXACT same as handleExport
          for (let i = 0; i <= numColsToDraw; i++) {
              const x = firstColOffset + i * scaledCellSize;
              if (x >= 0 && x <= actualGridWidth) {
                  tempCtx.beginPath();
                  tempCtx.moveTo(x, 0);
                  tempCtx.lineTo(x, actualGridHeight);
                  tempCtx.stroke();
              }
          }
          for (let i = 0; i <= numRowsToDraw; i++) {
              const y = firstRowOffset + i * scaledCellSize;
               if (y >= 0 && y <= actualGridHeight) {
                  tempCtx.beginPath();
                  tempCtx.moveTo(0, y);
                  tempCtx.lineTo(actualGridWidth, y);
                  tempCtx.stroke();
              }
          }
          
          // Add boundary lines - EXACT same as handleExport
          tempCtx.beginPath();
          tempCtx.moveTo(actualGridWidth, 0);
          tempCtx.lineTo(actualGridWidth, actualGridHeight);
          tempCtx.stroke();
          
          tempCtx.beginPath();
          tempCtx.moveTo(0, actualGridHeight);
          tempCtx.lineTo(actualGridWidth, actualGridHeight);
          tempCtx.stroke();
          tempCtx.restore();

          // Labels - EXACT same as handleExport
          if (exportLabelSize > 0) {
            tempCtx.fillStyle = labelColor;
            const labelFontSize = Math.min(12 * scale, scaledCellSize * 0.3);
            tempCtx.font = `${labelFontSize}px sans-serif`;
            tempCtx.textAlign = 'center';
            tempCtx.textBaseline = 'middle';

            // Column labels - Top - EXACT same as handleExport
            for (let i = 0; i < numCellCols; i++) {
                const xOnSlice = firstColOffset + i * scaledCellSize;
                
                if (xOnSlice >= 0 && xOnSlice + scaledCellSize <= actualGridWidth) {
                    const char = String.fromCharCode(65 + ((startColIndex + i) % 26));
                    const labelY = imageOffsetY - exportLabelSize / 2;
                    tempCtx.fillText(char, imageOffsetX + xOnSlice + scaledCellSize / 2, labelY);
                }
            }
            
            // Column labels - Bottom - EXACT same as handleExport
            for (let i = 0; i < numCellCols; i++) {
                const xOnSlice = firstColOffset + i * scaledCellSize;
                
                if (xOnSlice >= 0 && xOnSlice + scaledCellSize <= actualGridWidth) {
                    const char = String.fromCharCode(65 + ((startColIndex + i) % 26));
                    tempCtx.fillText(char, imageOffsetX + xOnSlice + scaledCellSize / 2, imageOffsetY + scaledSliceHeight + exportLabelSize / 2);
                }
            }
            
            // Row labels - Left - EXACT same as handleExport
            for (let i = 0; i < numCellRows; i++) {
                const yOnSlice = firstRowOffset + i * scaledCellSize;
                
                if (yOnSlice >= 0 && yOnSlice + scaledCellSize <= actualGridHeight) {
                    const numLabel = startRowIndex + i + 1;
                    const labelX = imageOffsetX - exportLabelSize / 2;
                    tempCtx.fillText(numLabel.toString(), labelX, imageOffsetY + yOnSlice + scaledCellSize / 2);
                }
            }
            
            // Row labels - Right - EXACT same as handleExport
            for (let i = 0; i < numCellRows; i++) {
                const yOnSlice = firstRowOffset + i * scaledCellSize;
                
                if (yOnSlice >= 0 && yOnSlice + scaledCellSize <= actualGridHeight) {
                    const numLabel = startRowIndex + i + 1;
                    tempCtx.fillText(numLabel.toString(), imageOffsetX + scaledSliceWidth + exportLabelSize / 2, imageOffsetY + yOnSlice + scaledCellSize / 2);
                }
            }
          }
          
          // Reference lines - EXACT same as handleExport (med mellomrom fra grid-etiketter)
          if (showReferencePoints) {
            const lineThickness = 4 * scale;
            const referenceSpacing = 10 * scale; // Mellomrom mellom etiketter og referanselinjer
            const contentWithLabelsWidth = scaledSliceWidth + (2 * exportLabelSize);
            const contentWithLabelsHeight = scaledSliceHeight + (2 * exportLabelSize);
            
            // Calculate position of content area (grid + labels) + spacing
            const contentStartX = imageOffsetX - exportLabelSize - referenceSpacing;
            const contentStartY = imageOffsetY - exportLabelSize - referenceSpacing;
            const contentWidth = contentWithLabelsWidth + (2 * referenceSpacing);
            const contentHeight = contentWithLabelsHeight + (2 * referenceSpacing);
            
            // Top line: over grid-kartet (kun grid-bredde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.top;
            tempCtx.fillRect(imageOffsetX, imageOffsetY - exportLabelSize - referenceSpacing - lineThickness, scaledSliceWidth, lineThickness);
            
            // Right line: til høyre for grid-kartet (kun grid-høyde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.right;
            tempCtx.fillRect(imageOffsetX + scaledSliceWidth + exportLabelSize + referenceSpacing, imageOffsetY, lineThickness, scaledSliceHeight);
            
            // Bottom line: under grid-kartet (kun grid-bredde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.bottom;
            tempCtx.fillRect(imageOffsetX, imageOffsetY + scaledSliceHeight + exportLabelSize + referenceSpacing, scaledSliceWidth, lineThickness);
            
            // Left line: til venstre for grid-kartet (kun grid-høyde, ikke møter hjørner)
            tempCtx.fillStyle = referenceColors.left;
            tempCtx.fillRect(imageOffsetX - exportLabelSize - referenceSpacing - lineThickness, imageOffsetY, lineThickness, scaledSliceHeight);
          }
          
          // Badge - EXACT same as handleExport
          tempCtx.save();
          
          const cellSizeMm = unit === 'mm' ? cellSize : ((cellSize / dpi) * 25.4);
          let gridSizeInfo;
          
          if (cellSizeMm >= 1000) {
            const meters = (cellSizeMm / 1000).toFixed(1);
            gridSizeInfo = `Målestokk: ${meters}m per rute`;
          } else if (cellSizeMm >= 100) {
            const cm = (cellSizeMm / 10).toFixed(0);
            gridSizeInfo = `Målestokk: ${cm}cm per rute`;
          } else if (cellSizeMm >= 10) {
            const cm = (cellSizeMm / 10).toFixed(1);
            gridSizeInfo = `Målestokk: ${cm}cm per rute`;
          } else {
            gridSizeInfo = `Målestokk: ${cellSizeMm.toFixed(1)}mm per rute`;
          }
          
          const badgeFontSize = Math.max(8, Math.min(10, scaledSliceWidth * 0.004)) * scale;
          tempCtx.font = `${badgeFontSize}px sans-serif`;
          tempCtx.textAlign = 'center';
          tempCtx.textBaseline = 'middle';
          
          const badgePadding = 2 * scale;
          const combinedText = `${mapName} (${sliceName}) • ${gridSizeInfo}`;
          const textWidth = tempCtx.measureText(combinedText).width;
          const badgeWidth = textWidth + badgePadding * 2;
          const badgeHeight = badgeFontSize + badgePadding * 2;
          
          let badgeX, badgeY;
          
          if (showReferencePoints) {
            badgeX = (tempCanvas.width - badgeWidth) / 2;
            badgeY = badgePadding;
          } else {
            badgeX = (tempCanvas.width - badgeWidth) / 2;
            badgeY = (badgeSpacing - badgeHeight) / 2;
          }
          
          const cornerRadius = 2 * scale;
          tempCtx.fillStyle = '#FFFFFF';
          tempCtx.beginPath();
          tempCtx.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, cornerRadius);
          tempCtx.fill();
          
          tempCtx.fillStyle = '#000000';
          tempCtx.fillText(combinedText, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);
          
          tempCtx.restore();
          
          // Draw compass letters if any are enabled
          if (hasCompassLetters(compassLetters)) {
            drawCompassLetters(compassLetters, {
              canvas: tempCanvas,
              ctx: tempCtx,
              scale: scale,
              imageOffsetX: imageOffsetX,
              imageOffsetY: imageOffsetY,
              imageWidth: scaledSliceWidth,
              imageHeight: scaledSliceHeight,
              showReferencePoints: showReferencePoints,
              labelColor: labelColor
            });
          }
          
          return new Promise<Blob>((resolve, reject) => {
            tempCanvas.toBlob((blob) => {
              if (blob) resolve(blob);
              else reject(new Error('Failed to generate slice image'));
            }, 'image/png', 0.9);
          });
        }}
        onSaveComplete={(result) => {
          if (result.driveUrl) {
            toast({
              title: 'Saved to Google Drive',
              description: 'Your grid map has been saved successfully.',
            });
          }
        }}
      />
      
      <FloatingInfoButton />
    </div>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<div>Loading...</div>}>
      <HomeContent />
    </Suspense>
  );
}

    
